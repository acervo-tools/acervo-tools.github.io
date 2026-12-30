import { expect, test } from '@playwright/test'
import { SCENES, openPage, answer, throwHandful, way } from './page.ts'

test('nobody else learns of the visit and nothing is left stored', async ({ page, context, baseURL }) => {
  const outside: string[] = []
  page.on('request', (r) => {
    const url = new URL(r.url())
    if (!['data:', 'blob:'].includes(url.protocol) && url.origin !== new URL(baseURL!).origin) outside.push(r.url())
  })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await openPage(page)
  await throwHandful(page)
  await way(page, 'Hazlo tú').click()
  await answer(page, 'A la izquierda')
  await answer(page, 'Autorizar 24 pasos')
  await expect(page.locator('#chat')).toContainText('He hecho los 24 pasos y los he comprobado.')
  for (const e of SCENES) await page.locator(e).scrollIntoViewIfNeeded()

  expect(outside).toEqual([])
  expect(await context.cookies()).toEqual([])
  const stored = await page.evaluate(async () => ({
    local: localStorage.length,
    session: sessionStorage.length,
    databases: (await indexedDB.databases()).length,
    caches: (await caches.keys()).length,
    workers: (await navigator.serviceWorker.getRegistrations()).length,
  }))
  expect(stored).toEqual({ local: 0, session: 0, databases: 0, caches: 0, workers: 0 })
})

test('it weighs less than 350 KB, with everything loaded', async ({ page, context }) => {
  const cdp = await context.newCDPSession(page)
  await cdp.send('Network.enable')
  let bytes = 0
  cdp.on('Network.loadingFinished', (e) => (bytes += e.encodedDataLength))
  await openPage(page)
  await page.locator('#instalar').scrollIntoViewIfNeeded()
  await page.waitForLoadState('networkidle')
  console.log(`      transferred: ${(bytes / 1024).toFixed(1)} KB`)
  expect(bytes).toBeGreaterThan(50_000)
  expect(bytes).toBeLessThan(350 * 1024)
})

for (const [name, late, limit] of [
  ['with fonts on time', 0, 0.001],
  // This is when the text could move. Below 0.1 it already counts as good.
  ['with fonts 600 ms late', 600, 0.02],
] as const) {
  test(`nothing jumps on loading or on scrolling down, and the text arrives before the grain, ${name}`, async ({ page }) => {
    if (late) {
      await page.route('**/*.woff2', async (route) => {
        await new Promise((r) => setTimeout(r, late))
        await route.continue()
      })
    }
    await page.addInitScript(() => {
      const w = window as unknown as { jumps: string[]; painted: number }
      w.jumps = []
      new PerformanceObserver((l) => {
        for (const e of l.getEntries() as Array<PerformanceEntry & { value: number; hadRecentInput: boolean; sources: Array<{ node: Element | null }> }>) {
          if (!e.hadRecentInput) w.jumps.push(`${e.value.toFixed(4)} ${e.sources.map((s) => s.node?.nodeName + '.' + s.node?.className).join(' ')}`)
        }
      }).observe({ type: 'layout-shift', buffered: true })
      const watcher = setInterval(() => {
        if (!document.querySelector('#scene-cover.painted')) return
        w.painted = performance.now()
        clearInterval(watcher)
      }, 4)
    })
    await openPage(page)
    const height = await page.evaluate(() => document.documentElement.scrollHeight)
    for (let y = 0; y < height; y += 700) {
      await page.mouse.wheel(0, 700)
      await page.waitForTimeout(40)
    }
    const { jumps, painted, text } = await page.evaluate(() => ({
      jumps: (window as unknown as { jumps: string[] }).jumps,
      painted: (window as unknown as { painted: number }).painted,
      text: performance.getEntriesByName('first-contentful-paint')[0]!.startTime,
    }))
    console.log(`      first text: ${text.toFixed(0)} ms; first grain: ${painted.toFixed(0)} ms`)
    const sum = jumps.reduce((n, s) => n + parseFloat(s), 0)
    console.log(`      cumulative layout shift ${name}: ${sum.toFixed(4)}`)
    expect(sum, jumps.join('\n')).toBeLessThan(limit)
    expect(text).toBeLessThanOrEqual(painted)
  })
}
