# The Acervo page

Acervo is a set of tools for using AI. This repository holds the page that explains it and introduces the first two, Caletre and Hebra. It is published at https://acervo-tools.github.io.

It is a static page built with Vite and TypeScript, without a framework. The grain, the words it forms and the thread are computed and painted here, with hand-written WebGL2. It requests nothing from third parties and stores nothing in the browser.

What visitors read is in Spanish. The code and everything about it are in English.

## Getting started

You need Node 22.12 or later.

```sh
npm install
npm run build
```

The page ends up in `dist/`, and `dist/index.html` opens with a double click, without a server. Safari uses a fallback font then, but only when it is opened that way.

Those same files can be published as they are on any server, inside a folder too, because every address is relative.

To work on it, `npm run dev` serves it at http://localhost:4731 and refreshes it on every change.

## Testing

```sh
npm test            # the physics, the letters, the thread and the game
npm run test:e2e    # the built page, in Chromium
```

Before the second one, install the browser once with `npx playwright install chromium`. The test run builds the page itself and serves it on port 4732, which has to be free.

The page has also been checked in Edge and in WebKit, which is Safari's engine. Not yet in Firefox or on a real phone.

## Publishing

On every push to `main`, GitHub runs the unit tests, builds the page and publishes it. If anything fails, the version that was up stays up. The steps are in `.github/workflows/publish.yml`.

The tests of the whole page are meant for a computer with a graphics card, and the workflow does not run them. Run them before pushing.

## Where things are

| Path | What is there |
|---|---|
| `index.html` | The texts. The whole page can be read without JavaScript. |
| `src/lettering/` | The drawing of the letters, of the word *hebra* and of the logo, and how each word fits into its space. |
| `src/grain/` | The physics of the grain, the mould of each word and how it fills up. |
| `src/thread/` | The thread, with its route and how it is laid, tightened and cut. |
| `src/painting/` | What is drawn with WebGL, which is the grains, the thread, the tray and the bowls. |
| `src/scenes/` | One for each section of the page, with what falls, where and when. |
| `src/game/` | The Caletre game, with its rules, what the panel says and the hands that move the grain. |
| `src/base/` | The loop that moves and paints everything, the pane that stays pinned while scrolling and the jumps made with the menu. |
| `plugins/` | What draws the words into the HTML when the page is built. |
| `tests/`, `e2e/` | The tests of each piece and those of the whole page. |
| `licenses/` | The licenses of what is not ours. |

## House rules

- The grain may pass in front of a text as it falls, but it never stays on top, and the words it forms can always be read.
- When nobody touches anything, everything stops and no battery is used.
- Anyone who asks for less motion in the settings of their computer finds everything already in place.
- The text goes along with the grain and does not compete with it. It is set in a single, sober typeface, inside a centred box. The grain, on the other hand, falls across the full width.
- The texts are in everyday Spanish, without colons or semicolons.
- The Caletre panel shows the application, so it has its type, its colours and its buttons. If the application changes, the panel has to be changed here by hand.

The first five are covered by tests.

## Licenses

The code is under the Apache License 2.0, in `LICENSE`. The typeface is Archivo, under the SIL Open Font License, and the GitHub icon comes from Octicons, under the MIT License. Those two are in `licenses/`.

None of these licenses gives permission to use the names or logos of Acervo and its tools as trademarks.
