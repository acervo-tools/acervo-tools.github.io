import type { Plugin } from 'vite'
import { HEBRA, hebraPath } from '../src/lettering/hebra.ts'
import { compose, outlinesOf, ascentOf } from '../src/lettering/word.ts'
import { ACERVO } from '../src/lettering/logo.ts'
import { toSvg } from '../src/lettering/path.ts'

/**
 * When building, it writes into the HTML the words drawn in SVG, so the whole page can be read without
 * JavaScript and without WebGL. They are the same letters that are later made of grain, a little thinner and
 * always with the same proportion, because the room there will be is not known here.
 */
function wordSvg(text: string, ratio: number, name = ''): string {
  const width = 1000
  const module = compose(text, width, width).W
  const height = Math.round(module * ratio)
  const word = compose(text, width, height)
  const top = Math.ceil(ascentOf(word) - height)
  const bottom = Math.ceil(word.W * 0.02)
  const aria = name ? `role="img" aria-label="${name}"` : 'aria-hidden="true"'
  return `<svg viewBox="0 ${-top} ${width} ${height + top + bottom}" preserveAspectRatio="xMinYMax" ${aria} fill="currentColor"><path fill-rule="evenodd" d="${toSvg(outlinesOf(word))}"/></svg>`
}

export function words(): Plugin {
  return {
    name: 'acervo:words',
    transformIndexHtml: {
      order: 'pre',
      handler: (html) =>
        html
          .replace('<!-- logo:acervo -->', `<svg viewBox="0 0 ${ACERVO.width} ${ACERVO.height}" aria-hidden="true" fill="currentColor"><path d="${ACERVO.d}"/></svg>`)
          .replace('<!-- word:acervo -->', wordSvg('acervo', 1.45))
          .replace(
            '<!-- hebra -->',
            `<svg class="hebra__path" viewBox="${HEBRA.box.join(' ')}" preserveAspectRatio="xMidYMax" aria-hidden="true"><path d="${hebraPath()}"/></svg>`,
          ),
    },
  }
}

/**
 * Leaves what is built as plain files. When the page is opened with a double click, the browser does not load
 * modules or styles requested with `crossorigin`, so the program goes as an ordinary script, wrapped so that
 * it leaves no globals behind. The fonts stay as they are, because without `crossorigin` they would be
 * downloaded twice.
 */
export function plainFiles(): Plugin {
  return {
    name: 'acervo:plain-files',
    apply: 'build',
    config: () => ({ base: './' }),
    generateBundle(_, out) {
      for (const chunk of Object.values(out)) {
        if (chunk.type !== 'chunk') continue
        if (chunk.imports.length || chunk.dynamicImports.length || chunk.exports.length) this.error('The program has to fit in a single file, without modules.')
        chunk.code = `(()=>{"use strict";${chunk.code}\n})();\n`
      }
    },
    transformIndexHtml: {
      order: 'post',
      handler: (html) => html.replace('<script type="module" crossorigin ', '<script defer ').replace('<link rel="stylesheet" crossorigin ', '<link rel="stylesheet" '),
    },
  }
}
