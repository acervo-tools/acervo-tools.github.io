import { expect, test, type Locator, type Page } from '@playwright/test'
import { openPage, action, enlargeText, findGrain, centre, answer, grainOnTable, atRest, grainAt, goToCaletre, canvasOf, way, wheel, redIn, coveredTexts } from './page.ts'

/**
 * Caletre is explained by using it. On one side is the panel of the application and on the other a porcelain
 * tray with ninety grains and two bowls. The pane stays pinned and scrolling down takes the steps, and at any
 * moment you can carry on by hand.
 */

const chat = (page: Page): Locator => page.locator('#chat')
const headline = (page: Page): Locator => page.locator('#caletre-headline')
/** The point of the run the page is at, from 0 to 1. */
const point = (page: Page): Promise<number> =>
  page.locator('#caletre').evaluate((e) => {
    const { top, height } = e.getBoundingClientRect()
    return -top / (height - e.querySelector<HTMLElement>('.caletre__pane')!.offsetHeight)
  })

async function carryTo(page: Page, from: { x: number; y: number }, side: 'left' | 'right'): Promise<void> {
  const bowl = await centre(page.locator(`.bowl--${side}`))
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(bowl.x, bowl.y, { steps: 8 })
  await page.mouse.up()
}

test.describe('by hand', () => {
  test.beforeEach(async ({ page }) => {
    await openPage(page)
    await grainOnTable(page)
  })

  test('the arrows reach the 24 red beans', async ({ page }) => {
    await findGrain(page, 'judía roja')
    const reached = await page.evaluate(() => {
      const focus = document.querySelector('#table-focus')!
      const notice = document.querySelector('#table-notice')!
      const ring = document.querySelector('#ring')!
      const arrows = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']
      const spots = new Set<string>()
      // A random walk, always the same one, long enough to step on everything that can be stepped on.
      let random = 7
      for (let k = 0; k < 20_000; k++) {
        random = (random * 1103515245 + 12345) & 0x7fffffff
        focus.dispatchEvent(new KeyboardEvent('keydown', { key: arrows[(random >> 16) & 3]!, bubbles: true, cancelable: true }))
        const { x, y } = ring.getBoundingClientRect()
        if (notice.textContent!.startsWith('judía roja')) spots.add(`${Math.round(x)},${Math.round(y)}`)
      }
      return spots.size
    })
    expect(reached).toBe(24)
  })

  test('«Enséñame». It points at the first one, ticks off each step when you do it, and does not correct a mistake for you', async ({ page }) => {
    await expect(chat(page)).toContainText('¿Cómo lo hacemos?')
    await way(page, 'Enséñame').click()
    await expect(way(page, 'Enséñame')).toHaveAttribute('aria-pressed', 'true')
    await expect(headline(page)).toHaveText('Lo haces tú, y te enseña.')
    await expect(page.locator('#ring')).toBeVisible()
    await expect(page.locator('#tag')).toHaveText('judía roja, larga y curva')
    const steps = page.locator('.lesson li')
    await expect(steps).toHaveClass(['now', 'pending', 'pending'])
    await carryTo(page, await centre(page.locator('#ring')), 'right')
    await expect(steps).toHaveClass(['done', 'now', 'pending'])
    await atRest(page)
    expect(await redIn(page, 'right')).toBeGreaterThan(0.01)

    const chickpea = await findGrain(page, 'garbanzo')
    await page.mouse.move(chickpea.x, chickpea.y)
    await expect(page.locator('#tag')).toHaveText('garbanzo, redondo y con pico')
    await carryTo(page, chickpea, 'right')
    await expect(chat(page).locator('> :last-child')).toContainText('Eso es un garbanzo. Si no lo querías ahí, sácalo.')
    await expect(steps, 'it does not count towards the score').toHaveClass(['done', 'now', 'pending'])
  })

  test('«Ayúdame». It brings the similar ones closer, but does not move them for you', async ({ page }) => {
    await way(page, 'Ayúdame').click()
    await expect(headline(page)).toHaveText('Lo hacéis a medias.')
    await findGrain(page, 'judía roja')
    await page.keyboard.press('Enter')
    await page.keyboard.press('ArrowRight')
    await expect(chat(page)).toContainText('Te he acercado 4 que se le parecen. Decide tú.')
    await atRest(page)
    // Only one in the bowl, because the other four wait in the tray.
    const one = await redIn(page, 'right')
    expect(one).toBeGreaterThan(0.01)
    expect(one).toBeLessThan(0.09)
  })

  test('«Hazlo tú». It asks where, shows the plan, and moves nothing without permission', async ({ page }) => {
    await way(page, 'Hazlo tú').click()
    await expect(chat(page)).toContainText('¿A qué cuenco las paso?')
    await answer(page, 'A la izquierda')
    await expect(chat(page)).toContainText('Pasar las 24 judías rojas al cuenco de la izquierda')
    await expect(chat(page)).toContainText('No se tira nada.')
    await page.waitForTimeout(500)
    expect(await redIn(page, 'left')).toBe(0)
    await action(page, 'No').click()
    await expect(chat(page)).toContainText('Has dicho que no. No he movido nada.')
    await page.waitForTimeout(500)
    expect(await redIn(page, 'left')).toBe(0)
  })

  test('however fast you answer, the plan waits for your permission', async ({ page }) => {
    await way(page, 'Hazlo tú').click()
    // With the mouse where the button is, like a person, without waiting for the page to finish scrolling.
    const { x, y } = await centre(action(page, 'A la derecha'))
    await page.mouse.click(x, y)
    await expect(action(page, 'Autorizar 24 pasos')).toBeVisible()
    await page.waitForTimeout(900)
    await expect(action(page, 'Autorizar 24 pasos')).toBeVisible()
    expect(await redIn(page, 'right'), 'and meanwhile it moves none').toBe(0)
  })

  test('it stops halfway, says how many it has done, and undoes it', async ({ page }) => {
    await way(page, 'Hazlo tú').click()
    await answer(page, 'A la derecha')
    await expect(page.locator('#stop')).toBeHidden()
    await answer(page, 'Autorizar 24 pasos')
    await expect(chat(page)).toContainText(/[5-9] de 24/)
    await page.locator('#stop').click()
    await expect(page.locator('#stop')).toBeHidden()
    const moved = Number(/He parado cuando llevaba (\d+) de los 24 pasos/.exec((await chat(page).textContent())!)![1])
    expect(moved).toBeGreaterThan(4)
    expect(moved).toBeLessThan(24)
    await atRest(page)
    await expect(chat(page)).toContainText(`He parado cuando llevaba ${moved} de los 24 pasos.`)
    expect(await redIn(page, 'right')).toBeGreaterThan(0.05)
    await action(page, 'Deshacer').click()
    await expect(chat(page)).toContainText('Lo he deshecho y todo ha vuelto a su sitio.')
    await atRest(page)
    expect(await redIn(page, 'right')).toBe(0)
  })

  test('remembering. With another pile it already knows the bowl you told it, says how it knows, and can be corrected and made to forget', async ({ page }) => {
    await way(page, 'Hazlo tú').click()
    await answer(page, 'A la derecha')
    await expect(chat(page)).toContainText('Lo recordaré')
    await answer(page, 'Autorizar 24 pasos')
    await expect(chat(page)).toContainText('He hecho los 24 pasos y los he comprobado.')
    await atRest(page)
    await action(page, 'Echar otro montón, a ver si se acuerda').click()
    await expect(headline(page)).toHaveText('Y se acuerda para otra vez.')
    await expect(chat(page)).toContainText('Lo sé porque me lo has dicho.')
    // What was said before stays on screen, but without its buttons.
    await expect(chat(page)).toContainText('He hecho los 24 pasos y los he comprobado.')
    expect(await chat(page).getByRole('button').allTextContents()).toEqual(['Corregir', 'Olvidar', 'Autorizar 24 pasos', 'No'])
    await expect(chat(page).locator('> :last-child')).toContainText('al cuenco de la derecha')
    await action(page, 'Corregir').click()
    await expect(chat(page)).toContainText('Recuerdo corregido')
    await expect(chat(page).locator('> :last-child')).toContainText('al cuenco de la izquierda')
    await action(page, 'Olvidar').click()
    await expect(chat(page)).toContainText('Un recuerdo olvidado.')
    await expect(chat(page).locator('> :last-child')).toContainText('¿A qué cuenco las paso?')
    await expect(headline(page)).toHaveText('Y olvida lo que le pidas.')
  })

  test('a grain picked up with a click waits for a second click, and if you ask for something else meanwhile it goes back to its place', async ({ page }) => {
    const table = page.locator('#table')
    const one = await findGrain(page, 'judía roja')
    await page.mouse.click(one.x, one.y)
    await expect(table).toHaveClass(/with-grain/)
    await way(page, 'Hazlo tú').click()
    await expect(table).not.toHaveClass(/with-grain/)
    await answer(page, 'A la izquierda')
    const other = await findGrain(page, 'judía roja')
    await page.mouse.click(other.x, other.y)
    await expect(table).toHaveClass(/with-grain/)
    await answer(page, 'Autorizar 24 pasos')
    await expect(table).not.toHaveClass(/with-grain/)
    await expect(chat(page)).toContainText('He hecho los 24 pasos y los he comprobado.')
  })

  test('holding down Enter authorises nothing, it answers one question and stays on the next', async ({ page }) => {
    await way(page, 'Hazlo tú').click()
    await action(page, 'A la izquierda').focus()
    for (let k = 0; k < 6; k++) {
      await page.keyboard.down('Enter')
      await page.waitForTimeout(90)
    }
    await page.keyboard.up('Enter')
    await expect(action(page, 'Autorizar 24 pasos')).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(chat(page)).toContainText('He hecho los 24 pasos y los he comprobado.')
  })

  test('if you put a chickpea in a bowl before choosing anything, whoever is listening is told too', async ({ page }) => {
    await carryTo(page, await findGrain(page, 'garbanzo'), 'right')
    await expect(chat(page)).toContainText('Eso es un garbanzo')
    await expect(chat(page)).toHaveAttribute('aria-live', 'polite')
  })

  test('on choosing another way, the plan that nobody authorised disappears', async ({ page }) => {
    await way(page, 'Hazlo tú').click()
    await answer(page, 'A la derecha')
    await way(page, 'Ayúdame').click()
    await expect(action(page, 'Autorizar 24 pasos')).toHaveCount(0)
    await expect(page.locator('.bowl.waiting')).toHaveCount(0)
  })

  test('if you leave while it is working, it does not bring you back when it finishes', async ({ page }) => {
    await way(page, 'Hazlo tú').click()
    await answer(page, 'A la izquierda')
    await action(page, 'Autorizar 24 pasos').press('Enter')
    await page.locator('#instalar').evaluate((e) => e.scrollIntoView({ block: 'start', behavior: 'instant' }))
    // On choosing, the page was gliding down, and that trip still moves a few pixels in the next frame.
    await page.waitForTimeout(150)
    const where = await page.evaluate(() => scrollY)
    await expect(chat(page)).toContainText('He hecho los 24 pasos y los he comprobado.')
    await expect(action(page, 'Deshacer')).toBeFocused()
    expect(await page.evaluate(() => scrollY)).toBe(where)
  })

  test('with the keyboard, the focus always goes to what comes next, to «Detener» while it works and then to what can be done', async ({ page }) => {
    await way(page, 'Hazlo tú').press('Enter')
    await action(page, 'A la izquierda').press('Enter')
    await expect(action(page, 'Autorizar 24 pasos')).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.locator('#stop')).toBeFocused()
    await page.waitForTimeout(400)
    await page.keyboard.press('Enter')
    await expect(action(page, 'Seguir')).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(action(page, /^Autorizar/)).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(action(page, 'Deshacer')).toBeFocused()
    await page.keyboard.press('Space')
    await expect(action(page, 'Ver el plan otra vez')).toBeFocused()
  })

  test('whoever hears it instead of seeing it is told each thing once, and not the twenty-four steps', async ({ page }) => {
    await way(page, 'Hazlo tú').click()
    await answer(page, 'A la derecha')
    await page.evaluate(() => {
      const w = window as unknown as { said: string[] }
      w.said = []
      const list = document.querySelector('#chat')!
      // While it is busy, assistive technology waits. When it no longer is, it reads whatever has changed.
      let pending = new Set<Element>()
      new MutationObserver((changes) => {
        for (const c of changes) for (const n of c.addedNodes) if (n.nodeType === 1) pending.add(n as Element)
        if (list.getAttribute('aria-busy') === 'true') return
        for (const n of pending) if (n.isConnected) w.said.push(n.textContent!.trim())
        pending = new Set()
      }).observe(list, { childList: true, attributes: true, attributeFilter: ['aria-busy'] })
    })
    await answer(page, 'Autorizar 24 pasos')
    await expect(chat(page)).toContainText('He hecho los 24 pasos y los he comprobado.')
    await page.waitForTimeout(300)
    const said = await page.evaluate(() => (window as unknown as { said: string[] }).said)
    expect(said).toHaveLength(2)
    expect(said[0]).toContain('He hecho los 24 pasos y los he comprobado.')
    expect(said[1]).toContain('Echar otro montón')
  })
})

/** Records the headlines shown at the top, in order. */
const recordHeadlines = (page: Page): Promise<void> =>
  page.evaluate(() => {
    const e = document.querySelector('#caletre-headline')!
    const w = window as unknown as { headlines: string[] }
    w.headlines = [e.textContent!]
    new MutationObserver(() => w.headlines.at(-1) === e.textContent || w.headlines.push(e.textContent!)).observe(e, { childList: true, characterData: true, subtree: true })
  })
const headlines = (page: Page): Promise<string[]> => page.evaluate(() => (window as unknown as { headlines: string[] }).headlines)
const ALL = ['Tú eliges cuál.', 'Lo haces tú, y te enseña.', 'Lo hacéis a medias.', 'Lo hace Caletre.', 'Y se acuerda para otra vez.']

for (const [width, height] of [[390, 844], [768, 1024], [1440, 900], [2995, 1575]] as const) {
  test(`at ${width}x${height}, on scrolling down the pane stays pinned and the game takes its steps, with the three ways and another pile`, async ({ page }) => {
    test.slow()
    await page.setViewportSize({ width, height })
    await openPage(page)
    await grainOnTable(page)
    await recordHeadlines(page)
    for (let p = 0.02; p <= 1.0001; p += 0.02) {
      await goToCaletre(page, p)
      await page.waitForTimeout(90)
      expect(Math.abs((await page.locator('.caletre__pane').boundingBox())!.y), `pinned at ${p.toFixed(2)}`).toBeLessThan(1)
    }
    await expect.poll(() => headlines(page), { timeout: 25_000 }).toEqual(ALL)
    await expect(chat(page).locator('> :last-child')).toContainText('He hecho los 24 pasos y los he comprobado.', { timeout: 15_000 })
    await atRest(page)
    expect(await redIn(page, 'left')).toBeGreaterThan(0.3)
    expect(await coveredTexts(page, 100, '#caletre')).toEqual([])
    // And on scrolling all the way up it is left as it was on arrival.
    await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }))
    await expect(headline(page)).toHaveText('Tú eliges cuál.')
    await grainOnTable(page)
    expect(await redIn(page, 'left')).toBe(0)
  })
}

test('going down in one go shows the same, without skipping any step', async ({ page }) => {
  test.slow()
  await page.setViewportSize({ width: 1440, height: 900 })
  await openPage(page)
  await grainOnTable(page)
  await recordHeadlines(page)
  await goToCaletre(page, 1)
  await expect.poll(() => headlines(page), { timeout: 25_000 }).toEqual(ALL)
})

test('if you take over halfway through, the page waits for you, and goes on when you scroll on', async ({ page }) => {
  await openPage(page)
  await goToCaletre(page, 0.98)
  await expect(way(page, 'Ayúdame')).toHaveAttribute('aria-pressed', 'true', { timeout: 15_000 })
  await way(page, 'Enséñame').click()
  await page.waitForTimeout(2500)
  await expect(way(page, 'Enséñame')).toHaveAttribute('aria-pressed', 'true')
  await wheel(page, 40)
  await expect(way(page, 'Hazlo tú')).toHaveAttribute('aria-pressed', 'true', { timeout: 15_000 })
})

test('with a grain picked up, scrolling on puts it back and the tour goes on', async ({ page }) => {
  await openPage(page)
  await grainOnTable(page)
  const one = await findGrain(page, 'judía roja')
  await page.mouse.click(one.x, one.y)
  await expect(page.locator('#table')).toHaveClass(/with-grain/)
  await goToCaletre(page, 0.4)
  await expect(way(page, 'Ayúdame')).toHaveAttribute('aria-pressed', 'true', { timeout: 15_000 })
  await expect(page.locator('#table')).not.toHaveClass(/with-grain/)
})

test('on a phone held sideways, the bowls go to the sides and do not shrink to nothing', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 })
  await openPage(page)
  await grainOnTable(page)
  const [tray, left, right] = await page.locator('.tray, .bowl--left, .bowl--right').evaluateAll((all) => all.map((e) => e.getBoundingClientRect().toJSON() as DOMRect))
  expect(Math.min(left!.width, right!.width)).toBeGreaterThan(100)
  expect([left!.right <= tray!.left, right!.left >= tray!.right]).toEqual([true, true])
  await carryTo(page, await findGrain(page, 'judía roja'), 'right')
  await atRest(page)
  expect(await redIn(page, 'right')).toBeGreaterThan(0.01)
})

test('without scrolling through it, nothing starts by itself', async ({ page }) => {
  await openPage(page)
  await grainOnTable(page)
  await page.waitForTimeout(1500)
  await expect(headline(page)).toHaveText('Tú eliges cuál.')
  await expect(chat(page).getByRole('button')).toHaveCount(3)
})

test('whoever chooses a way further on takes the page along, and goes on scrolling from there', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openPage(page)
  await grainOnTable(page)
  await chat(page).getByRole('button', { name: /^Hazlo tú/ }).click()
  await expect.poll(() => point(page)).toBeGreaterThan(0.53)
  await page.waitForTimeout(1200)
  expect(await point(page)).toBeLessThan(0.6)
  await expect(chat(page), 'it waits to be told').toContainText('¿A qué cuenco las paso?')
  await page.mouse.move(720, 120)
  await wheel(page, 500)
  await expect(chat(page)).toContainText('He hecho los 24 pasos y los he comprobado.', { timeout: 15_000 })
})

test('whoever opens the page already at Caletre arrives at its pane, and sees the grain fall', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openPage(page, false, '#caletre')
  await expect.poll(() => page.locator('.caletre__pane').evaluate((e) => Math.abs(e.getBoundingClientRect().top))).toBeLessThan(1)
  await expect(page.locator('#table')).toHaveClass(/painted/)
  await atRest(page)
  expect(await point(page)).toBeLessThan(0.05)
  const c = (await page.locator('.tray').boundingBox())!
  expect(await grainAt(page, '#table', { x: c.x, y: c.y, width: c.width, height: c.height })).toBeGreaterThan(0.12)
})

/** The colour of some points of the china, without the grain on top. */
const porcelain = (page: Page, points: ReadonlyArray<readonly [number, number]>): Promise<number[][]> =>
  page.locator('#table .porcelain').evaluate((canvas: HTMLCanvasElement, points) => {
    const o = canvas.getBoundingClientRect()
    const e = canvas.width / o.width
    const ctx = canvas.getContext('2d')!
    return points.map(([x, y]) => [...ctx.getImageData(Math.round((x! - o.left) * e), Math.round((y! - o.top) * e), 1, 1).data])
  }, points)

for (const [width, height] of [[390, 844], [1440, 900], [2995, 1575]] as const) {
  test(`at ${width}x${height} the tray and the bowls are porcelain, white, with no blue, with volume and each in its place`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await openPage(page)
    await grainOnTable(page)
    const boxes = await Promise.all(['.tray', '.bowl--left', '.bowl--right'].map(async (s) => (await page.locator(s).boundingBox())!))
    const lights: number[] = []
    for (const c of boxes) {
      const inside = await porcelain(page, [0.3, 0.5, 0.7].flatMap((u) => [0.3, 0.5, 0.7].map((v) => [c.x + c.width * u, c.y + c.height * v] as const)))
      for (const [r, g, b, a] of inside) {
        expect(a).toBe(255)
        expect(Math.min(r!, g!, b!), 'light').toBeGreaterThan(165)
        expect(b! - r!, 'not blue').toBeLessThan(16)
        expect(r! - b!, 'nor yellow').toBeLessThan(16)
        lights.push(r! + g! + b!)
      }
      // Outside its edge there is nothing but shadow.
      const [corner] = await porcelain(page, [[c.x + 1, c.y + 1]])
      expect(corner![3]).toBeLessThan(200)
    }
    expect(Math.max(...lights) - Math.min(...lights), 'with lights and shadows').toBeGreaterThan(40)
    // All the grain rests inside the tray, not on its lip.
    const b = boxes[0]!
    const rim = await page.locator('.tray').evaluate((e) => parseFloat(getComputedStyle(e).borderTopWidth))
    const total = await grainAt(page, '#table', { x: b.x, y: b.y, width: b.width, height: b.height })
    const inner = { x: b.x + rim * 0.4, y: b.y + rim * 0.4, width: b.width - rim * 0.8, height: b.height - rim * 0.8 }
    expect((await grainAt(page, '#table', inner)) * inner.width * inner.height).toBeGreaterThan(total * b.width * b.height * 0.999)
  })
}

for (const [width, height] of [[360, 660], [390, 844], [768, 1024], [1024, 768], [1280, 660], [1440, 900], [1920, 1080], [2995, 1575]] as const) {
  test(`at ${width}x${height} everything can be seen at once, the panel, the tray, the bowls and the text, and nothing covers anything`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await openPage(page)
    await grainOnTable(page)
    const menu = (await page.locator('.header').boundingBox())!
    const pieces = await page.evaluate(() =>
      ['.caletre__text', '#panel', '.tray', '.bowl--left', '.bowl--right'].map((what) => {
        const e = document.querySelector(what)!
        const r = document.createRange()
        r.selectNodeContents(e)
        const { left, right, top, bottom } = (e.matches('span') ? r : e).getBoundingClientRect()
        return { what, left, right, top, bottom }
      }),
    )
    const failures: string[] = []
    for (const [k, a] of pieces.entries()) {
      if (a.top < menu.y + menu.height + 4 || a.bottom > height || a.left < 0 || a.right > width) failures.push(`${a.what} sticks out: ${JSON.stringify(a)}`)
      for (const b of pieces.slice(k + 1)) if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5) failures.push(`${a.what} covers ${b.what}`)
    }
    expect(failures).toEqual([])
    const smallest = await page.locator('#caletre :is(p, li, button, small, span):not(.visually-hidden)').evaluateAll((all) => Math.min(...all.filter((e) => (e as HTMLElement).offsetWidth && e.textContent!.trim()).map((e) => parseFloat(getComputedStyle(e).fontSize))))
    expect(smallest, 'it is readable').toBeGreaterThanOrEqual(11)
  })
}

for (const [width, height, touch] of [[1440, 900, false], [1024, 700, false], [768, 1024, true], [600, 900, true], [390, 844, true], [360, 740, true], [320, 640, true]] as const) {
  test.describe(`at ${width} px`, () => {
    test.use({ viewport: { width, height }, hasTouch: touch, contextOptions: { reducedMotion: 'reduce' } })

    test('using it does not move what is below, and the last thing Caletre says can be seen', async ({ page }) => {
      await openPage(page)
      await grainOnTable(page)
      const tops = () => page.evaluate(() => ['#hebra', '#table', '#panel'].map((s) => Math.round(document.querySelector(s)!.getBoundingClientRect().top + scrollY)))
      const before = await tops()
      const done = () => expect(chat(page).locator('.card').last()).toContainText('los he comprobado')
      const steps: Array<[string, () => Promise<unknown>]> = [
        ['teach me', () => way(page, 'Enséñame').click()],
        ['help me', () => way(page, 'Ayúdame').click()],
        ['you do it', () => way(page, 'Hazlo tú').click()],
        ['the plan', () => answer(page, 'A la izquierda')],
        ['done', async () => {
          await answer(page, 'Autorizar 24 pasos')
          await done()
        }],
        ['next pile', () => action(page, 'Echar otro montón, a ver si se acuerda').click()],
        ['corrected', () => action(page, 'Corregir').click()],
        ['forgotten', () => action(page, 'Olvidar').click()],
      ]
      for (const [name, perform] of steps) {
        await perform()
        expect(await tops(), name).toEqual(before)
        const last = await chat(page).evaluate((e) => e.getBoundingClientRect().bottom - e.lastElementChild!.getBoundingClientRect().bottom)
        expect(last, `${name}: the end of the last message`).toBeGreaterThanOrEqual(-1)
      }
    })
  })
}

test.describe('with a finger', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

  test('a grain is tapped and then the bowl, or it is dragged without moving the page', async ({ page, context }) => {
    await openPage(page)
    await grainOnTable(page)
    const touch = await context.newCDPSession(page)
    const finger = (type: 'touchStart' | 'touchMove' | 'touchEnd', p?: { x: number; y: number }) =>
      touch.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [p] : [] })
    const bowl = await centre(page.locator('.bowl--left'))
    const one = await findGrain(page, 'judía roja')
    await page.touchscreen.tap(one.x, one.y)
    await page.touchscreen.tap(bowl.x, bowl.y)
    await atRest(page)
    const withOne = await redIn(page, 'left')
    expect(withOne).toBeGreaterThan(0.01)

    const other = await findGrain(page, 'judía roja')
    const before = await page.evaluate(() => scrollY)
    await finger('touchStart', other)
    await page.waitForTimeout(260)
    for (let k = 1; k <= 8; k++) await finger('touchMove', { x: other.x + ((bowl.x - other.x) * k) / 8, y: other.y + ((bowl.y - other.y) * k) / 8 })
    await finger('touchEnd')
    await atRest(page)
    expect(await redIn(page, 'left')).toBeGreaterThan(withOne * 1.4)
    expect(await page.evaluate(() => scrollY)).toBe(before)
  })

  test('swiping a finger fast over the grain scrolls the page, and takes no grain along', async ({ page, context }) => {
    await openPage(page)
    await grainOnTable(page)
    const touch = await context.newCDPSession(page)
    const finger = (type: 'touchStart' | 'touchMove' | 'touchEnd', p?: { x: number; y: number }) =>
      touch.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [p] : [] })
    const one = await findGrain(page, 'judía roja')
    const before = await page.evaluate(() => scrollY)
    await finger('touchStart', one)
    await page.waitForTimeout(40)
    for (let k = 1; k <= 8; k++) await finger('touchMove', { x: one.x, y: one.y - 16 * k })
    await finger('touchEnd')
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(before + 60)
    await expect(page.locator('#table')).not.toHaveClass(/with-grain/)
  })

  test('while learning, tapping a grain tells how to recognise it', async ({ page }) => {
    await openPage(page)
    await grainOnTable(page)
    await way(page, 'Enséñame').tap()
    const one = await findGrain(page, 'garbanzo')
    await page.touchscreen.tap(one.x, one.y)
    await page.waitForTimeout(300)
    await expect(page.locator('#tag')).toBeVisible()
  })

  test('a finger can hit the three ways and the buttons of Caletre', async ({ page }) => {
    await openPage(page)
    await grainOnTable(page)
    await way(page, 'Hazlo tú').tap()
    await action(page, 'A la izquierda').tap()
    await expect(action(page, 'Autorizar 24 pasos')).toBeVisible()
    const boxes = await page.locator('#panel button:visible').evaluateAll((all) => all.map((e) => ({ what: e.textContent, height: e.getBoundingClientRect().height, width: e.getBoundingClientRect().width })))
    expect(boxes.length).toBeGreaterThan(5)
    expect(boxes.filter((c) => Math.min(c.height, c.width) < 36)).toEqual([])
  })
})

test('with the type at double size, if it fits it stays pinned and whole in view, and if not it is released and everything can be read by scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 700 })
  await openPage(page)
  const pane = page.locator('.caletre__pane')
  // Both measurements at once, because with the type at double size the cover gets longer and everything
  // below it moves.
  const bottomOf = (what: string) => page.locator(what).evaluate((e) => e.getBoundingClientRect().bottom - e.closest('.caletre__pane')!.getBoundingClientRect().top)
  await enlargeText(page, ':root', 2)
  await expect(pane).toHaveCSS('position', 'sticky')
  for (const what of ['#panel', '.bowl--left']) expect(await bottomOf(what)).toBeLessThan(700)

  await page.setViewportSize({ width: 768, height: 640 })
  await expect(pane).toHaveCSS('position', 'relative')
  const [panel, next] = await Promise.all(['#panel', '#hebra'].map(async (s) => (await page.locator(s).boundingBox())!))
  expect(next!.y).toBeGreaterThan(panel!.y + panel!.height)
})

for (const [width, height] of [[1440, 900], [390, 844]] as const) {
  for (const missing of ['JavaScript', 'WebGL'] as const) {
    test(`at ${width}x${height}, without ${missing} the three ways can be read, it says what is missing and offers no button`, async ({ browser }) => {
      const context = await browser.newContext({ viewport: { width, height }, javaScriptEnabled: missing === 'WebGL' })
      const page = await context.newPage()
      await page.addInitScript(() => {
        const create = HTMLCanvasElement.prototype.getContext as (...a: unknown[]) => unknown
        HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
          return type.startsWith('webgl') ? null : create.call(this, type, ...rest)
        } as unknown as typeof HTMLCanvasElement.prototype.getContext
      })
      await page.goto('/')
      const caletre = page.locator('#caletre')
      for (const text of ['Lo haces tú. Te digo cómo y compruebo cada paso.', 'A medias. Eliges qué pasos me dejas.', 'Lo hago yo. Antes te enseño el plan.']) await expect(caletre.getByText(text)).toBeVisible()
      await expect(caletre.getByText(`El juego necesita ${missing}`)).toBeVisible()
      await expect(caletre.getByText(`El juego necesita ${missing === 'WebGL' ? 'JavaScript' : 'WebGL'}`)).toBeHidden()
      await expect(caletre.locator('button:visible')).toHaveCount(0)
      await expect(page.locator('#table')).toBeHidden()
      // The panel is centred, because there is nothing next to it any more.
      const c = (await page.locator('#panel').boundingBox())!
      expect(Math.abs(c.x + c.width / 2 - width / 2)).toBeLessThan(10)
      await context.close()
    })
  }
}

test('printed, Caletre takes up only the room it needs, without blank pages or a tray that cannot be seen', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openPage(page)
  await page.emulateMedia({ media: 'print' })
  await expect(page.locator('#table')).toBeHidden()
  await expect(page.locator('.panel__foot')).toBeHidden()
  const heights = await page.evaluate(() => ['.purpose', '.caletre'].map((s) => document.querySelector(s)!.getBoundingClientRect().height))
  for (const height of heights) expect(height).toBeLessThan(1000)
})

test('if the graphics card is lost before arriving, when it comes back the porcelain is there too', async ({ page }) => {
  await page.addInitScript(() => {
    const create = HTMLCanvasElement.prototype.getContext as (...a: unknown[]) => unknown
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
      const ctx = create.call(this, type, ...rest)
      if (type === 'webgl2') (window as unknown as { card: WEBGL_lose_context }).card = (ctx as WebGL2RenderingContext).getExtension('WEBGL_lose_context')!
      return ctx
    } as unknown as typeof HTMLCanvasElement.prototype.getContext
  })
  await openPage(page)
  await page.evaluate(() => (window as unknown as { card: WEBGL_lose_context }).card.loseContext())
  await goToCaletre(page)
  await page.waitForTimeout(400)
  await page.evaluate(() => (window as unknown as { card: WEBGL_lose_context }).card.restoreContext())
  await expect(page.locator('#table')).toHaveClass(/painted/)
  const c = await centre(page.locator('.bowl--left'))
  await expect.poll(async () => (await porcelain(page, [[c.x, c.y]]))[0]![3]).toBe(255)
  await atRest(page)
  expect(await canvasOf(page, '#table').evaluate((e: HTMLCanvasElement) => e.width)).toBeGreaterThan(100)
})
