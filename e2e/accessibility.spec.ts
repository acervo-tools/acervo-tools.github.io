import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { SCENES, openPage, action, findGrain, answer, atRest, grainAt, fingerprint, goToCaletre, way, askForStillness, redIn, isMoving } from './page.ts'

async function expectNoViolations(page: Page): Promise<void> {
  const { violations } = await new AxeBuilder({ page }).analyze()
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([])
}

test.describe('with reduced motion', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } })

  for (const [name, width, height] of [['desktop', 1280, 800], ['mobile', 390, 844]] as const) {
    test(`axe finds no violations (${name})`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await openPage(page)
      await expectNoViolations(page)
    })
  }

  test('axe finds none with the game running either', async ({ page }) => {
    await openPage(page)
    await way(page, 'Enséñame').click()
    await expect(page.locator('.lesson')).toBeVisible()
    await expectNoViolations(page)
    await way(page, 'Hazlo tú').click()
    await answer(page, 'A la derecha')
    await expectNoViolations(page)
    await answer(page, 'Autorizar 24 pasos')
    await expect(page.locator('#chat')).toContainText('los he comprobado')
    await expectNoViolations(page)
  })

  test('the Tab key goes through the whole page and the focus can always be seen', async ({ page }) => {
    await openPage(page)
    const stops: string[] = []
    for (let k = 0; k < 40; k++) {
      await page.keyboard.press('Tab')
      const stop = await page.evaluate(() => {
        const e = document.activeElement
        if (!e || e === document.body) return null
        const style = getComputedStyle(e)
        const c = e.getBoundingClientRect()
        const isSeen = style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) >= 2
        const inside = c.bottom > 0 && c.top < innerHeight && c.width > 0 && Number(style.opacity) > 0.4
        return { name: e.id || e.getAttribute('aria-label') || e.textContent!.trim(), isSeen, inside }
      })
      if (!stop) break
      expect(stop, stop.name).toMatchObject({ isSeen: true, inside: true })
      stops.push(stop.name)
    }
    expect(stops[0]).toBe('Saltar al contenido')
    for (const p of ['Acervo, volver al principio', 'chat', 'Enséñame', 'Ayúdame', 'Hazlo tú', 'table-focus', 'Instalar']) {
      expect(stops).toContain(p)
    }
  })

  test('everything appears in place and at rest', async ({ page }) => {
    await openPage(page)
    for (const e of SCENES) {
      const scene = page.locator(e)
      await scene.scrollIntoViewIfNeeded()
      await expect(scene).toHaveClass(/painted/)
      expect(await isMoving(page, scene, 120), e).toBe(false)
    }
  })

  test('on scrolling down, no section is shown empty before it is done', async ({ page }) => {
    await openPage(page)
    const empty = await page.evaluate(async () => {
      const frame = (): Promise<number> => new Promise((done) => requestAnimationFrame(done))
      const ctx = Object.assign(document.createElement('canvas'), { width: 64, height: 36 }).getContext('2d', { willReadFrequently: true })!
      const empty = (canvas: HTMLCanvasElement): boolean => {
        ctx.clearRect(0, 0, 64, 36)
        ctx.drawImage(canvas, 0, 0, 64, 36)
        return ctx.getImageData(0, 0, 64, 36).data.every((v, k) => k % 4 !== 3 || v === 0)
      }
      const all = new Set<string>()
      for (let y = 0; y <= document.documentElement.scrollHeight - innerHeight; y += 60) {
        scrollTo({ top: y, behavior: 'instant' })
        await frame()
        await frame()
        for (const e of document.querySelectorAll('.painted')) {
          const { top, bottom } = e.getBoundingClientRect()
          if (top < innerHeight && bottom > 0 && empty(e.querySelector('canvas')!)) all.add(e.id)
        }
      }
      return [...all]
    })
    expect(empty).toEqual([])
  })

  test('the piles do not grow on scrolling down, because they are already done', async ({ page }) => {
    await openPage(page)
    const piles = page.locator('#scene-piles')
    await expect(piles).toHaveClass(/painted/)
    await atRest(page)
    const pilesDone = await fingerprint(page, '#scene-piles')
    const height = page.viewportSize()!.height
    for (const y of [0.2, 0.5, 0.8, 1.1, 1.6]) {
      await page.evaluate((y) => scrollTo({ top: y, behavior: 'instant' }), height * y)
      await page.waitForTimeout(60)
      await atRest(page)
      expect(await fingerprint(page, '#scene-piles'), `scrolling ${y} screens`).toBe(pilesDone)
    }
    const c = (await piles.boundingBox())!
    expect(await grainAt(page, '#scene-piles', { x: c.width * 0.9, y: c.y + c.height * 0.6, width: c.width * 0.1, height: c.height * 0.15 }), 'and they are visible').toBeGreaterThan(0.6)
  })

  test('the game works just the same', async ({ page }) => {
    await openPage(page)
    await way(page, 'Hazlo tú').click()
    await answer(page, 'A la izquierda')
    await answer(page, 'Autorizar 24 pasos')
    await expect(page.locator('#chat')).toContainText('He hecho los 24 pasos y los he comprobado.')
    await atRest(page)
    expect(await redIn(page, 'left')).toBeGreaterThan(0.2)
  })
})

test('there is no pause button anywhere, neither while the grain falls nor with reduced motion', async ({ page }) => {
  const buttons = page.getByRole('button', { name: /paus|reanud/i, includeHidden: true })
  await openPage(page)
  for (const reducedMotion of ['no-preference', 'reduce'] as const) {
    await page.emulateMedia({ reducedMotion })
    for (const scene of SCENES) {
      await page.locator(scene).evaluate((e) => e.scrollIntoView({ block: 'center', behavior: 'instant' }))
      await page.waitForTimeout(200)
      await expect(buttons, `in ${scene}`).toHaveCount(0)
    }
  }
})

test('if someone asks for less motion with the grain falling into the tray, it comes out already in place, and if they stop asking for it nothing moves by itself', async ({ page }) => {
  await openPage(page)
  const table = page.locator('#table')
  await goToCaletre(page)
  await page.waitForTimeout(500)
  expect(await isMoving(page, table, 60), 'it is falling').toBe(true)
  await askForStillness(page, '#table')
  expect(await isMoving(page, table)).toBe(false)
  const b = (await page.locator('.tray').boundingBox())!
  expect(await grainAt(page, '#table', { x: b.x, y: b.y, width: b.width, height: b.height }), 'it does not stop halfway').toBeGreaterThan(0.2)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  expect(await isMoving(page, table), 'it does not move on its own').toBe(false)
})

test.describe('between two scenes', () => {
  test.use({ viewport: { width: 1440, height: 900 } })

  for (const [top, bottom] of [['#scene-cover', '#scene-piles'], ['#scene-piles', '#table']] as const) {
    test(`between ${top} and ${bottom}, if someone asks for less motion both stop`, async ({ page }) => {
      await openPage(page)
      // The boundary halfway up the window, and both of them moving.
      await page.locator(bottom).evaluate((e) => scrollTo({ top: e.getBoundingClientRect().top + scrollY - innerHeight / 2, behavior: 'instant' }))
      await page.waitForTimeout(700)
      const fingerprints = async (): Promise<number[]> => [await fingerprint(page, top), await fingerprint(page, bottom)]
      const before = await fingerprints()
      await page.waitForTimeout(120)
      const later = await fingerprints()
      expect(later[0], 'the upper one moves').not.toBe(before[0])
      expect(later[1], 'the lower one moves').not.toBe(before[1])
      await askForStillness(page, top, bottom)
      const still = await fingerprints()
      await page.waitForTimeout(400)
      expect(await fingerprints()).toEqual(still)
    })
  }
})

/**
 * There is no button to stop it, so whatever starts moving by itself has to finish within five seconds. With
 * the clock of the page in our hands, it does not matter how busy the computer is.
 */
for (const [width, height] of [[390, 844], [1440, 900]] as const) {
  for (const scene of SCENES) {
    test(`at ${width}x${height}, ${scene} stops by itself within five seconds`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await page.clock.install({ time: new Date('2026-01-01T08:00:00') })
      await openPage(page)
      await atRest(page)
      await page.clock.pauseAt(new Date('2026-01-01T09:00:00'))
      // The cover, which has already fallen, starts again when the window changes.
      if (scene === '#scene-cover') await page.setViewportSize({ width: width - 6, height })
      else await page.locator(scene).evaluate((e) => e.scrollIntoView({ block: 'center', behavior: 'instant' }))
      const before = await fingerprint(page, scene)
      await page.waitForTimeout(250)
      await page.clock.runFor(1200)
      expect(await fingerprint(page, scene), 'it moves').not.toBe(before)
      await page.clock.runFor(5000 - 1200)
      const atEnd = await fingerprint(page, scene)
      await page.clock.runFor(600)
      expect(await fingerprint(page, scene), 'and it has already stopped').toBe(atEnd)
    })
  }
}

test('no button moves away from the mouse, and a click counts right up to its edges', async ({ page }) => {
  await openPage(page)
  const button = way(page, 'Ayúdame')
  await button.evaluate((b) => b.scrollIntoView({ block: 'center', behavior: 'instant' }))
  const { x, y, width, height } = (await button.boundingBox())!
  const [midX, midY] = [x + width / 2, y + height / 2]
  await button.evaluate((b) => {
    b.dataset['clicks'] = '0'
    // It is counted without letting the button do its job, which would be to choose that way.
    const count = (e: Event): void => {
      e.stopImmediatePropagation()
      b.dataset['clicks'] = String(Number(b.dataset['clicks']) + 1)
    }
    b.addEventListener('click', count, { capture: true })
  })
  // One pixel inside, because the browser rounds the edges.
  const edges = [[midX, y + 1], [midX, y + height - 1], [x + 1, midY], [x + width - 1, midY]] as const
  for (const [k, [px, py]] of edges.entries()) {
    // Slowly, like a person, so that if the button moves on hover it has time to.
    await page.mouse.move(px, py)
    await page.waitForTimeout(160)
    await page.mouse.move(px, py)
    await page.mouse.down()
    await page.waitForTimeout(160)
    await page.mouse.up()
    await expect(button).toHaveAttribute('data-clicks', String(k + 1))
  }
})

test('the whole game with the keyboard', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await openPage(page)
  const chat = page.locator('#chat')
  await way(page, 'Enséñame').focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('#caletre-headline')).toHaveText('Lo haces tú, y te enseña.')
  await findGrain(page, 'judía roja')
  await page.keyboard.press('Enter')
  await expect(page.locator('#table-notice')).toContainText('Has cogido una judía roja.')
  await page.keyboard.press('ArrowRight')
  await expect(page.locator('.lesson li')).toHaveClass(['done', 'now', 'pending'])
  await atRest(page)
  expect(await redIn(page, 'right')).toBeGreaterThan(0.01)
  // And the same by handing it over. As it has already seen which bowl they go to, it does not ask and shows the plan.
  await way(page, 'Hazlo tú').focus()
  await page.keyboard.press('Enter')
  await expect(chat.locator('> :last-child')).toContainText('al cuenco de la derecha')
  await action(page, /^Autorizar/).press('Enter')
  await expect(chat).toContainText(/He hecho los \d+ pasos y los he comprobado\./)
})
