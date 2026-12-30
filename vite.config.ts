import { defineConfig } from 'vite'
import { plainFiles, words } from './plugins/words.ts'

export default defineConfig({
  plugins: [words(), plainFiles()],
  server: { port: 4731, strictPort: true },
  preview: { port: 4732, strictPort: true },
})
