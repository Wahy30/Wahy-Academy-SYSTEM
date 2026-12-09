import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './visual-qa',
  testMatch: '**/*.spec.mjs',
  outputDir: 'test-results/visual-qa',
  timeout: 45_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  workers: process.env.CI ? 2 : undefined,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:4173',
    browserName: 'chromium',
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    reducedMotion: 'reduce',
  },
  webServer: {
    command: 'npx vite preview --config vite.visual-qa.config.ts --host 127.0.0.1 --port 4173 --strictPort',
    url: 'http://127.0.0.1:4173/visual-qa.html',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
