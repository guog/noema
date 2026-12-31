import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'tests',
  timeout: 45000,
  workers: 1,
  reporter: 'line',
  use: {
    channel: process.env.BROWSER || (process.platform === 'win32' ? 'chrome' : undefined),
    launchOptions: {
      args: ['--enable-gpu', '--enable-unsafe-swiftshader', ...(process.platform === 'win32' ? ['--use-angle=d3d11'] : [])],
    },
    viewport: { width: 1100, height: 760 },
    screenshot: 'only-on-failure',
  },
})
