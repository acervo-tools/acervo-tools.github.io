import type { Plugin } from 'vite'
import { english as caletreInEnglish } from '../src/languages/caletre.en.ts'
import { spanish as caletreInSpanish } from '../src/languages/caletre.es.ts'
import type { Voice } from '../src/languages/caletre.ts'
import { english } from '../src/languages/page.en.ts'
import { spanish } from '../src/languages/page.es.ts'

export type Language = 'en' | 'es'

const SITE = 'https://acervo.tools/'
/** English is at the root and Spanish in its folder. */
const FOLDER: Readonly<Record<Language, string>> = { en: '', es: 'es/' }

const words = ({ modes, panel, headline }: Voice): Record<string, string> => ({
  'headline.choose': headline.choose,
  ...Object.fromEntries(Object.entries(modes).flatMap(([mode, { name, explanation }]) => [[`${mode}.name`, name], [`${mode}.explanation`, explanation]])),
  ...Object.fromEntries(Object.entries(panel).flatMap(([key, text]) => (typeof text === 'string' ? [[`panel.${key}`, text]] : []))),
})
const TEXTS: Readonly<Record<Language, Readonly<Record<string, string>>>> = {
  en: { lang: 'en', ...english, ...words(caletreInEnglish) },
  es: { lang: 'es', ...spanish, ...words(caletreInSpanish) },
}

/**
 * Whoever has their browser in Spanish is taken to the page in Spanish, unless they have picked a language, they
 * come from the other page. Opened with a double click, it stays where it is. It goes before anything is painted.
 */
const FIRST_VISIT = `<script>
      (function () {
        try {
          var language = localStorage.getItem('acervo-language')
          for (var i = 0; !language && i < navigator.languages.length; i++) {
            var code = navigator.languages[i].slice(0, 2).toLowerCase()
            if (code === 'en' || code === 'es') language = code
          }
          var stay = location.protocol === 'file:' || document.referrer.indexOf(location.origin + '/') === 0
          if (language === 'es' && !stay) location.replace('es/' + location.search + location.hash)
        } catch (e) {}
      })()
    </script>`

const addresses = (language: Language): string =>
  [
    `<link rel="canonical" href="${SITE}${FOLDER[language]}" />`,
    `<link rel="alternate" hreflang="en" href="${SITE}" />`,
    `<link rel="alternate" hreflang="es" href="${SITE}${FOLDER.es}" />`,
    `<link rel="alternate" hreflang="x-default" href="${SITE}" />`,
  ].join('\n    ')

/** The links between languages are relative, so that the page also works in the folder of a repository. */
function choice(language: Language): string {
  const link = (to: Language): string => {
    const href = to === language ? './' : language === 'en' ? FOLDER[to] : '../'
    return `<a href="${href}" lang="${to}" hreflang="${to}"${to === language ? ' aria-current="true"' : ''}>${to.toUpperCase()}</a>`
  }
  return `<nav class="languages" aria-label="${TEXTS[language]['language']}">${link('en')} ${link('es')}</nav>`
}

/** Puts the page in a language. A text that is missing is an error, not a gap. */
export function write(html: string, language: Language): string {
  return html
    .replace('<!-- addresses -->', addresses(language))
    .replace('<!-- first-visit -->', language === 'en' ? FIRST_VISIT : '')
    .replaceAll('<!-- languages -->', choice(language))
    .replace(/\{\{([\w.]+)\}\}/g, (_, key: string) => {
      const text = TEXTS[language][key]
      if (text === undefined) throw new Error(`There is no text called ${key} in ${language}`)
      return text
    })
}

/** The page is built once, and then it is written in each language. Both share the program, the styles and the font. */
export function languages(): Plugin {
  return {
    name: 'acervo:languages',
    transformIndexHtml: {
      order: 'pre',
      handler: (html, { server, originalUrl }) => (server ? write(html, originalUrl?.startsWith('/es') ? 'es' : 'en') : html),
    },
    generateBundle: {
      order: 'post',
      handler(_, out) {
        const page = out['index.html']
        if (page?.type !== 'asset') return this.error('The page has not been built.')
        const html = String(page.source)
        page.source = write(html, 'en')
        this.emitFile({ type: 'asset', fileName: 'es/index.html', source: write(html.replace(/(src|href)="\.\//g, '$1="../'), 'es') })
      },
    },
  }
}
