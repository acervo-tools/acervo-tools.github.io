import { expect, test, type Browser, type Page } from '@playwright/test'
import { openPage, textsOf } from './page.ts'

/**
 * English is at the root and Spanish in its folder. Whoever arrives for the first time gets the one of their
 * browser, and whoever picks one keeps it.
 */
test.use({ contextOptions: { reducedMotion: 'reduce' } })

const ROOT = 'http://localhost:4732/'
const PAGES = [['english', 'en', ROOT, 'EN'], ['spanish', 'es', `${ROOT}es/`, 'ES']] as const

/** The links that can be seen, at the top or at the end of the page. */
const choice = (page: Page, language: 'EN' | 'ES') => page.locator('.languages:visible').getByRole('link', { name: language, exact: true })

for (const [name, lang, address, mark] of PAGES) {
  test(`the page in ${name} is all in its language, and tells search engines where the other one is`, async ({ page }) => {
    await page.goto(address)
    await expect(page.locator('#scene-cover')).toHaveClass(/painted/)
    await expect(page.locator('html')).toHaveAttribute('lang', lang)
    const { page: own } = textsOf(name)
    const { page: other } = textsOf(name === 'english' ? 'spanish' : 'english')
    await expect(page).toHaveTitle(own.title)
    await expect(page.locator('h1')).toHaveText(own.headline)
    const html = await page.evaluate(() => document.documentElement.outerHTML)
    expect(Object.values(other).filter((text) => html.includes(`>${text}<`) || html.includes(`"${text}"`))).toEqual([])
    await expect(page.locator('.languages:visible [aria-current]')).toHaveText(mark)
    await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href', address.replace(ROOT, 'https://acervo.tools/'))
    expect(await page.locator('link[rel=alternate]').evaluateAll((all) => all.map((e) => `${e.getAttribute('hreflang')} ${e.getAttribute('href')}`))).toEqual(['en https://acervo.tools/', 'es https://acervo.tools/es/', 'x-default https://acervo.tools/'])
  })
}

test('Caletre speaks the language of the page, to whoever sees it and to whoever hears it', async ({ page }) => {
  await page.goto('./es/')
  await expect(page.locator('#scene-cover')).toHaveClass(/painted/)
  const { caletre } = textsOf('spanish')
  await expect(page.locator('#caletre-headline')).toHaveText(caletre.headline.choose)
  await page.locator('.panel__modes').getByRole('button', { name: caletre.modes.learn.name, exact: true }).click()
  await expect(page.locator('#caletre-headline')).toHaveText(caletre.headline.learn)
  await expect(page.locator('#chat')).toContainText(caletre.learn.title)
  await expect(page.locator('#panel-hint')).toHaveText(caletre.modes.learn.hint)
  await page.locator('#table-focus').focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('#table-notice')).toHaveText(/^Has cogido una? .+\. Elige el cuenco con la flecha izquierda o la derecha\.$/)
  await page.keyboard.press('ArrowLeft')
  await expect(page.locator('#table-notice')).toContainText('al cuenco de la izquierda.')
})

/** Someone with their browser in that language, who has never been here. */
async function visitor(browser: Browser, locale: string, run: (page: Page) => Promise<void>): Promise<void> {
  const context = await browser.newContext({ locale, reducedMotion: 'reduce' })
  await run(await context.newPage())
  await context.close()
}

for (const [locale, address] of [['es-ES', `${ROOT}es/`], ['es-MX', `${ROOT}es/`], ['en-GB', ROOT], ['fr-FR', ROOT]] as const) {
  test(`whoever has their browser in ${locale} arrives at ${address}, at the section of the link`, async ({ browser }) => {
    await visitor(browser, locale, async (page) => {
      await page.goto(`${ROOT}#hebra`)
      await expect(page).toHaveURL(`${address}#hebra`)
      await expect(page.locator('#hebra h2')).toBeInViewport()
      expect(await page.evaluate(() => localStorage.length), 'and nothing is stored').toBe(0)
    })
  })
}

test('whoever picks a language keeps it, whatever their browser says', async ({ browser }) => {
  await visitor(browser, 'es-ES', async (page) => {
    await page.goto(ROOT)
    await expect(page).toHaveURL(`${ROOT}es/`)
    await choice(page, 'EN').click()
    await expect(page).toHaveURL(ROOT)
    await expect(page.locator('html')).toHaveAttribute('lang', 'en')
    // The next day, writing the address.
    const another = await page.context().newPage()
    await another.goto(ROOT)
    await expect(another.locator('#scene-cover')).toHaveClass(/painted/)
    await expect(another).toHaveURL(ROOT)
    await choice(another, 'ES').click()
    await expect(another).toHaveURL(`${ROOT}es/`)
    expect(await another.evaluate(() => ({ ...localStorage }))).toEqual({ 'acervo-language': 'es' })
  })
})

test('opening the English page from the Spanish one in another tab does not send you back', async ({ browser }) => {
  await visitor(browser, 'es-ES', async (page) => {
    await page.goto(ROOT, { referer: `${ROOT}es/` })
    await expect(page.locator('#scene-cover')).toHaveClass(/painted/)
    await expect(page).toHaveURL(ROOT)
  })
})

test('on a phone the languages go at the end of the page, and on a computer in the header', async ({ page }) => {
  await openPage(page)
  await expect(page.locator('.header .languages')).toBeVisible()
  await expect(page.locator('.footer .languages')).toBeHidden()
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(page.locator('.header .languages')).toBeHidden()
  await choice(page, 'ES').click()
  await expect(page).toHaveURL(`${ROOT}es/`)
})

test('the language can be changed without JavaScript, and by opening the files with a double click', async ({ browser, page }) => {
  const context = await browser.newContext({ javaScriptEnabled: false })
  const still = await context.newPage()
  await still.goto(ROOT)
  await choice(still, 'ES').click()
  await expect(still.locator('h1')).toHaveText(textsOf('spanish').page.headline)
  await choice(still, 'EN').click()
  await expect(still).toHaveURL(ROOT)
  await context.close()
  const file = (name: string): string => new URL(`../dist/${name}`, import.meta.url).href
  await page.goto(file('index.html'))
  await choice(page, 'ES').click()
  await expect(page).toHaveURL(file('es/index.html'))
  await choice(page, 'EN').click()
  await expect(page).toHaveURL(file('index.html'))
})
