/// <reference types="node" />

import { defineConfig, devices } from '@playwright/test';
import path from 'node:path';

// Browser smoke test of the built app (issue #225). It serves frontend/dist
// with `vite preview`, so run `yarn build` first. Playwright loads this file
// as CommonJS, so __dirname is defined.
const frontendDir = path.resolve(__dirname, '../..');

export default defineConfig({
  testDir: '.',
  testMatch: '**/*.smoke.spec.ts',
  // Keep run artifacts in git-ignored node_modules, out of the source tree.
  outputDir: path.join(frontendDir, 'node_modules', '.playwright', 'test-results'),
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:4173',
    headless: true,
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: {
    command: 'npx vite preview --port 4173 --strictPort',
    cwd: frontendDir,
    url: 'http://localhost:4173',
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
