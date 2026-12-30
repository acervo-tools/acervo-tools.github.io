import { defineConfig } from '@playwright/test'

/**
 * The tests run against what gets published, built and served on port 4732. Each one opens its own page, so
 * they all run in parallel.
 */
export default defineConfig({
  testDir: 'e2e',
  outputDir: 'node_modules/.cache/playwright',
  fullyParallel: true,
  // More than enough, because on a computer busy with other things the grain takes longer to fall.
  timeout: 60_000,
  expect: { timeout: 6_000 },
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:4732',
    browserName: 'chromium',
    viewport: { width: 1280, height: 800 },
    launchOptions: {
      // Without this, headless Chromium paints WebGL in software.
      args: process.platform === 'darwin' ? ['--use-angle=metal'] : ['--use-gl=angle', '--ignore-gpu-blocklist'],
    },
  },
  webServer: {
    command: 'npm run build && npm run preview',
    url: 'http://localhost:4732',
    reuseExistingServer: false,
    timeout: 60_000,
  },
})
