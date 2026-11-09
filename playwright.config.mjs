import { defineConfig, devices } from '@playwright/test';
import { parseDevPort, devOrigin } from './scripts/moq-dev-config.mjs';
// HOLO_MOQ_DEV_PORT (default 5173) lets this suite run beside another dev server.
const origin = devOrigin(parseDevPort(process.env.HOLO_MOQ_DEV_PORT));

export default defineConfig({
  outputDir: 'test-results/browser',
  testDir: './tests/e2e',
  timeout: 45000,
  expect: { timeout: 20000 },
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: process.env.CI ? 'github' : 'list',
  use: { baseURL: origin, trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'npm run dev',
    url: origin,
    reuseExistingServer: false,
    timeout: 60000
  }
});
