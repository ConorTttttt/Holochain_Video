import { defineConfig, devices } from '@playwright/test';
export default defineConfig({
  testDir: './tests/e2e-live',
  timeout: 45000, fullyParallel: false, workers: 1,
  reporter: process.env.CI ? 'github' : 'list',
  use: { baseURL: 'http://127.0.0.1:5173', trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    { command: 'node scripts/mock-moq-service.mjs', url: 'http://127.0.0.1:4480/api/state',
      reuseExistingServer: false, timeout: 30000 },
    { command: 'npm run dev:moq', url: 'http://127.0.0.1:5173',
      reuseExistingServer: false, timeout: 60000 }
  ]
});
