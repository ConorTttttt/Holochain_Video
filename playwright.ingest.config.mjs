import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig, devices } from '@playwright/test';
export default defineConfig({
  outputDir: 'test-results/ingest',
  testDir: './tests/e2e-ingest',
  timeout: 65000, fullyParallel: false, workers: 1,
  reporter: process.env.CI ? 'github' : 'list',
  use: { baseURL:'http://127.0.0.1:5173', trace:'retain-on-failure', acceptDownloads:true },
  projects:[{ name:'chromium', use:{...devices['Desktop Chrome']} }],
  webServer:{
    command:'npm run dev:ingest',
    env: { HOLO_VIDEO_UPLOAD_HOME: mkdtempSync(join(tmpdir(), 'holo-upload-browser-')) },
    url:'http://127.0.0.1:5173',
    reuseExistingServer:false,
    timeout:60000
  }
});
