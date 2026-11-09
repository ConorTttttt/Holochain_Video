import { defineConfig, devices } from '@playwright/test';
import { parseDevPort, devOrigin } from './scripts/moq-dev-config.mjs';
// Honors HOLO_MOQ_DEV_PORT (default 5173). The MOCK service always uses 127.0.0.1:4480.
const origin = devOrigin(parseDevPort(process.env.HOLO_MOQ_DEV_PORT));
export default defineConfig({
  outputDir: 'test-results/moq',
  testDir: './tests/e2e-live',
  timeout: 45000, fullyParallel: false, workers: 1,
  reporter: process.env.CI ? 'github' : 'list',
  use: { baseURL: origin, trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    { command: 'node scripts/mock-moq-service.mjs', url: 'http://127.0.0.1:4480/api/state',
      reuseExistingServer: false, timeout: 30000 },
    { command: 'npm run dev:moq', url: origin,
      reuseExistingServer: false, timeout: 60000 }
  ]
});
