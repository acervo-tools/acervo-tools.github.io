import { defineConfig } from 'vite'
import { languages } from './plugins/languages.ts'
import { plainFiles, words } from './plugins/words.ts'

export default defineConfig({
  plugins: [words(), languages(), plainFiles()],
  server: { port: 4731, strictPort: true },
  preview: { port: 4732, strictPort: true },
})
