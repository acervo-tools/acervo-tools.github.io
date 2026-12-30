import { expect, test, type Page } from '@playwright/test'
import { openPage, SCENES, grainAt, read } from './page.ts'

test.use({ contextOptions: { reducedMotion: 'reduce' } })

test('the cover says what it is and each thing is defined', async ({ page }) => {
  await openPage(page)
  await expect(page.locator('h1')).toHaveText('Inteligencia artificial para ampliar tus capacidades, no para sustituirlas.')
  await expect(page.locator('h1')).toBeInViewport({ ratio: 1 })
  // Acervo is not an AI, it is a set of tools for using one. And whoever finds it in a search engine is told the same.
  const whatItIs = 'Acervo es un conjunto de herramientas con las que usar la IA para aprender lo que te interesa y quitarte de encima lo que no.'
  await expect(page.locator('.cover__text p')).toHaveText(`${whatItIs} Su código será abierto.`)
  await expect(page).toHaveTitle('Acervo, herramientas para usar la IA')
  expect(await page.locator('meta[name=description]').getAttribute('content')).toContain(whatItIs)
  // And nothing else. First the word, and below it the headline and what explains it.
  await expect(page.locator('.cover__face :is(h1, h2, p, a, button)')).toHaveCount(2)
  expect(await page.locator('.cover__face > *').evaluateAll((all) => all.map((e) => e.classList[0] ?? e.localName))).toEqual(['cover__word', 'cover__text', 'canvas'])
  await expect(page.locator('#caletre h2')).toHaveText('Caletre te ayuda de tres maneras.')
  await expect(page.locator('#hebra h2')).toHaveText('Hebra será el hilo entre dos Caletres.')
})

test('the page is five sections, and the menu leads to the four that follow the cover', async ({ page }) => {
  await openPage(page)
  expect(await page.locator('main > section').evaluateAll((all) => all.map((e) => e.id))).toEqual(['acervo', 'proposito', 'caletre', 'hebra', 'instalar'])
  expect(await page.locator('.menu a').evaluateAll((all) => all.map((e) => `${e.textContent} ${e.getAttribute('href')}`))).toEqual(['La idea #proposito', 'Caletre #caletre', 'Hebra #hebra', 'Instalar #instalar'])
})

test('it says what does not exist yet, and offers nothing that is not there', async ({ page }) => {
  await openPage(page)
  // Hebra is told in the future tense, and the install section says that it cannot be done yet.
  await expect(page.locator('#hebra h2')).toContainText('será')
  await expect(page.locator('#instalar')).toContainText('se instalará')
  await expect(page.locator('#instalar')).toContainText('Pronto')
  await expect(page.locator('#instalar')).toContainText('todavía no se ha publicado')
  // No downloads and no mailing lists. All the links stay within the page, except the GitHub one.
  const links = await page.locator('a').evaluateAll((as) => as.map((a) => a.getAttribute('href')))
  expect(links.filter((h) => !h?.startsWith('#'))).toEqual(['https://github.com/acervo-tools'])
  await expect(page.locator('a[download], form, input[type=email]')).toHaveCount(0)
})

test('at the top, the GitHub icon leads to the organisation, and it tells whoever cannot see it where it goes', async ({ page }) => {
  await openPage(page)
  const source = page.locator('.header .source')
  await expect(source).toHaveAttribute('href', 'https://github.com/acervo-tools')
  await expect(source).toHaveAccessibleName('Acervo en GitHub')
  // Only the drawing, without the word.
  await expect(source).toHaveText('')
  await expect(source.locator('svg')).toBeVisible()
  await expect(source.locator('svg')).toHaveAttribute('aria-hidden', 'true')
})

test('nothing written has a colon or a semicolon, not even what is only heard', async ({ page }) => {
  await openPage(page)
  const written = await page.evaluate(() => {
    const texts = [document.title, document.querySelector('meta[name=description]')!.getAttribute('content')!]
    for (const e of document.body.querySelectorAll('*')) {
      if (e.matches('script, style')) continue
      for (const attribute of ['aria-label', 'title', 'alt', 'placeholder']) texts.push(e.getAttribute(attribute) ?? '')
      for (const n of e.childNodes) if (n.nodeType === Node.TEXT_NODE) texts.push(n.textContent!.trim())
    }
    return texts.filter(Boolean)
  })
  expect(written.length).toBeGreaterThan(60)
  expect(written.filter((t) => /[:;]/.test(t))).toEqual([])
})

test('the header says which language the page is in, and offers none that does not exist', async ({ page }) => {
  await openPage(page)
  const languages = page.locator('.header .languages')
  await expect(languages).toHaveAccessibleName('La página está en español y pronto estará también en inglés')
  await expect(languages.locator('[aria-current]')).toHaveText('ES')
  await expect(languages.locator('.soon')).toHaveText('EN')
  await expect(languages.locator('a, button')).toHaveCount(0)
})

test('the third sentence about the piles makes sense without remembering the other two', async ({ page }) => {
  await openPage(page)
  await expect(page.locator('.purpose__text span')).toHaveText([
    'Uno crece cuando te quita trabajo.',
    'El otro, cuando aprendes.',
    'Una herramienta que solo te quita trabajo te deja igual que estabas.',
  ])
})

test('Caletre ends with the panel and the game, with no note below and no names on the bowls', async ({ page }) => {
  await openPage(page)
  await expect(page.locator('.caletre__pane > :visible:not(.visually-hidden)')).toHaveCount(3)
  await expect(page.locator('#table')).toHaveText('')
  await expect(page.locator('#caletre')).not.toContainText(/Esto es un juego|piloto/)
})

for (const width of [320, 360, 540, 683, 768, 900, 1101, 1200, 1280, 1440, 1920]) {
  test(`at ${width} px there is no sideways scrolling and no text sticks out`, async ({ page }) => {
    await page.setViewportSize({ width, height: width < 500 ? 740 : 900 })
    await openPage(page)
    for (const e of SCENES) await page.locator(e).scrollIntoViewIfNeeded()
    const measures = await page.evaluate(() => {
      const root = document.documentElement
      const texts = [...document.querySelectorAll('h1, h2, h3, p, li, a, button, dt, dd')]
      const outside = texts
        .filter((e) => {
          const c = e.getBoundingClientRect()
          const hidden = e.closest('.visually-hidden, .skip-link, [hidden]')
          return !hidden && c.width > 0 && (c.left < -0.5 || c.right > innerWidth + 0.5 || e.scrollWidth > e.clientWidth + 1)
        })
        .map((e) => e.textContent!.trim().slice(0, 40))
      // And nothing that is read goes into the margin of the page.
      const margin = parseFloat(getComputedStyle(document.querySelector('.cover__face')!).paddingLeft)
      const onMargin = [...document.querySelectorAll('h1, h2, h3, p, li')]
        .filter((e) => {
          const line = document.createRange()
          line.selectNodeContents(e)
          return !e.closest('.visually-hidden') && [...line.getClientRects()].some((c) => c.width > 0 && c.right > innerWidth - margin + 1)
        })
        .map((e) => e.textContent!.trim().slice(0, 40))
      return { spare: root.scrollWidth - innerWidth, outside, onMargin }
    })
    expect(measures).toEqual({ spare: 0, outside: [], onMargin: [] })
  })
}

const WINDOWS = [
  // Phones, upright and on their side.
  [320, 568], [360, 640], [390, 844], [667, 375], [844, 390],
  // Half a laptop screen, foldables and tablets.
  [540, 900], [600, 900], [640, 800], [683, 650], [690, 900], [768, 1024],
  [1024, 700], [1280, 720], [1366, 650], [1366, 768], [1440, 900], [1920, 1080],
] as const
for (const [width, height] of WINDOWS) {
  test(`at ${width}x${height} the word goes above the text of the cover, without covering it, and is what stands out most`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await openPage(page)
    const boxes = await page.evaluate(() => {
      // Line by line, which is where there really is type.
      const lines = [...document.querySelectorAll('.cover__face :is(h1, p)')].flatMap((e) => {
        const r = document.createRange()
        r.selectNodeContents(e)
        return [...r.getClientRects()].filter((c) => c.width > 2)
      })
      return lines.map((c) => ({ x: c.x, y: c.y, width: c.width, height: c.height }))
    })
    // One line of headline and two of explanation, or more where they do not fit.
    expect(boxes.length).toBeGreaterThanOrEqual(3)
    for (const box of boxes) expect(await grainAt(page, '#scene-cover', box)).toBeLessThan(0.02)
    const [word, ...others] = await read(page, '#scene-cover')
    expect(others, 'on a single line').toEqual([])
    const { y0, y1, letters } = word!
    const headline = await page.locator('#tagline').evaluate((e) => parseFloat(getComputedStyle(e).fontSize))
    expect((y1 - y0) / headline, 'more than three times the headline').toBeGreaterThan(3)
    const box = (await page.locator('.cover__word').boundingBox())!
    expect((letters.at(-1)!.x1 - letters[0]!.x0) / box.width, 'from one edge of the box to the other').toBeGreaterThan(0.97)
    expect(Math.abs(box.x + box.width / 2 - width / 2), 'which is centred').toBeLessThan(1)
    const [top, bottom] = [Math.min(...boxes.map((c) => c.y)), Math.max(...boxes.map((c) => c.y + c.height))]
    expect(top - y1, 'the text goes below').toBeGreaterThanOrEqual(12)
    const next = (await page.locator('#proposito').boundingBox())!
    expect(next.y - bottom, 'there is air below').toBeGreaterThanOrEqual(20)
    // Below the letters, but in the first window, so that nobody has to scroll to find out what this is.
    expect(bottom, 'all of it readable without scrolling').toBeLessThanOrEqual(height)
  })
}

test('without JavaScript everything can be read and the words are still drawn', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false })
  const page = await context.newPage()
  await page.goto('/')
  await expect(page.locator('h1')).toBeVisible()
  await expect(page.locator('.cover__word svg')).toBeVisible()
  await expect(page.locator('#scene-hebra svg').first()).toBeVisible()
  await expect(page.locator('#table')).toBeHidden()
  await context.close()
})

/** Like a browser without WebGL. */
const withoutWebGL = (page: Page): Promise<unknown> =>
  page.addInitScript(() => {
    const create = HTMLCanvasElement.prototype.getContext as (...a: unknown[]) => unknown
    const noGl = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
      return type.startsWith('webgl') ? null : create.call(this, type, ...rest)
    }
    HTMLCanvasElement.prototype.getContext = noGl as unknown as typeof HTMLCanvasElement.prototype.getContext
    OffscreenCanvas.prototype.getContext = (() => null) as unknown as typeof OffscreenCanvas.prototype.getContext
  })

/** What may be missing, and the cover has to be readable all the same. */
const MISSING = {
  'without JavaScript': async () => {},
  'without WebGL': withoutWebGL,
  'if the JavaScript never arrives': (page: Page) => page.route('**/*.js', (r) => r.abort()),
}
const ROOMY = [[390, 844], [768, 1024], [1366, 650], [1440, 900], [1920, 900], [2560, 1000]] as const
const TIGHT = [[320, 568], [320, 256], [667, 375], [844, 390], [1440, 390]] as const
for (const [missing, prepare] of Object.entries(MISSING)) for (const [width, height] of missing === 'without JavaScript' ? [...ROOMY, ...TIGHT] : TIGHT) {
  test(`${missing}, at ${width}x${height} the text of the cover goes below the drawn word, without covering it or what comes next`, async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: missing !== 'without JavaScript', viewport: { width, height } })
    const page = await context.newPage()
    await prepare(page)
    await page.goto('/')
    const [text, word, next] = await Promise.all(['.cover__text', '.cover__word path', '#proposito'].map(async (s) => (await page.locator(s).boundingBox())!))
    const menu = (await page.locator('.header').boundingBox())!
    expect(word!.y - (menu.y + menu.height), 'the word starts below the menu').toBeGreaterThanOrEqual(12)
    expect(text!.y - (word!.y + word!.height), 'it ends before the text').toBeGreaterThanOrEqual(12)
    expect(word!.height, 'and it is readable').toBeGreaterThan(50)
    const [top, bottom] = [word!.y - (menu.y + menu.height), height - (text!.y + text!.height)]
    if (ROOMY.some(([w, h]) => w === width && h === height)) expect(Math.abs(top - bottom), `in the middle, with ${Math.round(top)} px above and ${Math.round(bottom)} below`).toBeLessThan(30)
    expect(next!.y - (text!.y + text!.height), 'and it all ends before what comes next').toBeGreaterThanOrEqual(12)
    await context.close()
  })
}

test('without WebGL the whole page can be seen and there are no errors', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(String(e)))
  await withoutWebGL(page)
  await page.goto('/')
  await expect(page.locator('.cover__word svg')).toBeVisible()
  await expect(page.locator('#scene-hebra svg').first()).toBeVisible()
  // With no grain to move, the controls that move it are not offered.
  for (const control of ['#table', '.panel__foot']) await expect(page.locator(control)).toBeHidden()
  await expect(page.locator('.caletre__note:visible')).toContainText('El juego necesita WebGL')
  expect(errors).toEqual([])
})

test('printed, the words come out drawn and undistorted, and nothing covers anything', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openPage(page)
  await page.emulateMedia({ media: 'print' })
  // When printing, the scenes are still painted, or have yet to be. The drawing comes out all the same, even
  // if the program does not notice.
  const [visibilities, inks] = await page.evaluate(() => [
    ['.cover__word', '.hebra__path'].map((s) => {
      const e = document.querySelector(s)!
      e.parentElement!.classList.add('painted')
      return getComputedStyle(e).visibility
    }),
    ['.cover__word', '.purpose', '.caletre', '.hebra', '.hebra__path', '.install', '.footer'].map((s) => {
      const { color, stroke, backgroundColor } = getComputedStyle(document.querySelector(s)!)
      return { s, ink: s === '.hebra__path' ? stroke : color, paper: backgroundColor }
    }),
  ])
  expect(visibilities).toEqual(['visible', 'visible'])
  for (const { s, ink, paper } of inks) {
    expect(Math.max(...ink.match(/\d+/g)!.slice(0, 3).map(Number)), `${s} is in dark ink`).toBeLessThan(180)
    expect(paper, `${s} wastes no background ink`).toBe('rgba(0, 0, 0, 0)')
  }
  // Paper is narrower than the window, and by then the program does not measure again.
  await page.evaluate(() => document.documentElement.style.setProperty('width', '760px'))
  await page.setViewportSize({ width: 760, height: 1080 })
  expect(await page.locator('canvas').evaluateAll((all) => all.filter((e) => getComputedStyle(e).display !== 'none').length), 'the grain is not printed').toBe(0)
  const [text, word, next] = await Promise.all(['.cover__text', '.cover__word path', '#proposito'].map(async (s) => (await page.locator(s).boundingBox())!))
  for (const s of ['.cover__word', '.hebra__path']) await expect(page.locator(s)).toBeVisible()
  expect(word!.width / word!.height).toBeGreaterThan(2.2)
  expect(text!.y).toBeGreaterThan(word!.y + word!.height)
  expect(next!.y).toBeGreaterThan(text!.y + text!.height)
})

test('at 1440 px the smallest type is still comfortable and no line goes over 70 characters, except where there are only two', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openPage(page)
  const paragraphs = await page.evaluate(() =>
    // The Caletre panel has the type of the application, which is the system font at its own size.
    [...document.querySelectorAll<HTMLElement>('main p, main li, main dd')]
      .filter((e) => e.getClientRects().length > 0 && !e.closest('.visually-hidden, .panel') && e.textContent!.trim().length > 40)
      .map((e) => {
        const walker = document.createTreeWalker(e, NodeFilter.SHOW_TEXT)
        const perLine = new Map<number, number>()
        const r = document.createRange()
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          for (let k = 0; k < n.textContent!.length; k++) {
            r.setStart(n, k)
            r.setEnd(n, k + 1)
            const c = r.getBoundingClientRect()
            if (c.width > 0) perLine.set(Math.round(c.bottom / 6), (perLine.get(Math.round(c.bottom / 6)) ?? 0) + 1)
          }
        }
        return { what: e.textContent!.trim().replace(/\s+/g, ' ').slice(0, 44), intro: e.matches('.cover__text p'), size: parseFloat(getComputedStyle(e).fontSize), length: Math.max(...perLine.values()) }
      }),
  )
  for (const p of paragraphs) console.log(`${p.size.toFixed(1)} px, ${p.length} chars: ${p.what}`)
  expect(paragraphs.length).toBeGreaterThan(4)
  // Running text, at 17 or more.
  expect(paragraphs.filter((p) => p.size < 17)).toEqual([])
  // The introduction is two centred lines, and there the eye does not lose its place.
  expect(paragraphs.filter((p) => p.length > (p.intro ? 75 : 70))).toEqual([])
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('in Hebra, each pile has its name right below', async ({ page }) => {
    await openPage(page)
    const edge = (e: string, side: 'top' | 'bottom') => page.locator(e).evaluate((n, side) => n.getBoundingClientRect()[side] + scrollY, side)
    const floor = await edge('#scene-hebra', 'bottom')
    for (const name of ['#hebra-yours', '#hebra-theirs']) {
      expect((await edge(name, 'top')) - floor).toBeLessThan(32)
      expect((await edge(name, 'top')) - floor).toBeGreaterThanOrEqual(0)
    }
  })
})
