import { defineConfig, devices } from '@playwright/test';

// The apps must already be running against a migrated, demo-seeded API; see e2e/README.md.
export default defineConfig({
  testDir: 'tests',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  retries: process.env.CI ? 1 : 0,
  workers: 1, // the specs share the demo outlet's inbox
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: { ...devices['Desktop Chrome'], trace: 'retain-on-failure' },
});
