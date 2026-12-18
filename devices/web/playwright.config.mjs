import { defineConfig, devices } from '@playwright/test';

// WEB_URL is a test build of the web app (built against the test server) served on this runner.
// Each device project runs every test. iPhone here is WebKit with the iPhone profile; the real iPhone
// Simulator run is in devices/ios.
const label = process.env.DEVICE_LABEL ?? 'web-local';

export default defineConfig({
  testDir: './tests',
  timeout: 120_000,
  retries: 0,
  workers: Number(process.env.WORKERS ?? 1),
  reporter: [['list'], ['json', { outputFile: `../../results/devices/${label}/web.json` }]],
  outputDir: `../../results/devices/${label}`,
  use: {
    baseURL: process.env.WEB_URL ?? 'http://127.0.0.1:4173',
    video: 'on',
    screenshot: 'on',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'chrome-desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'chrome-mobile', use: { ...devices['Pixel 7'] } },
    { name: 'iphone-safari', use: { ...devices['iPhone 15'] } },
  ],
});
