# Acervo landing page

This is the landing page for Acervo, a set of tools for using AI to expand your abilities, not to replace them. You can see it at [acervo.tools](https://acervo.tools).

It introduces the first two tools, Caletre and Hebra. Neither is out yet.

The grain, the thread and the Caletre game are not videos. The browser draws them as you scroll, and most of the code here is for that.

The page is in English and in Spanish. Both are built from `index.html`, and the texts are in `src/languages/`.

## Development

You need Node 22.12 or later.

```sh
npm install
npm run dev         # open http://localhost:4731
npm test            # check the code
npm run test:e2e    # check the whole page in Chromium
```

Before the last one, run `npx playwright install chromium` once.

Every push to `main` publishes the page. GitHub only runs `npm test` before that, so run the other one yourself.

## License

[Apache 2.0](LICENSE). The typeface is Archivo, under the SIL Open Font License, and the GitHub icon comes from Octicons, under the MIT License. Both licenses are in [`licenses/`](licenses).
